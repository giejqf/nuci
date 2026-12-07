# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=fwknopd
NUCI_APP_TITLE:=NuCI app: Single packet authorization
NUCI_APP_DEPENDS:=+fwknopd +qrencode +coreutils-timeout
NUCI_APP_EXTRA_DEPENDS:=nuci-base (>=0.5.0-r3)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
$(eval $(call BuildPackage,$(PKG_NAME)))
